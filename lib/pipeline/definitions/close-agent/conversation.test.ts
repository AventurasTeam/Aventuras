import type { AssistantModelMessage, ModelMessage } from 'ai'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'

import { applyDeltaAction } from '@/lib/actions/delta/apply-delta-action'
import {
  generateToolStep,
  type ContextWindowFailure,
  type PromptHalves,
  type ReplyCutOffFailure,
  type ResolveModelConfig,
  type ToolStep,
  type ToolStepCall,
  type ToolStepRequest,
  type ToolStepResult,
} from '@/lib/ai'
import {
  happeningAwareness,
  happenings,
  threads,
  type CloseTask,
  type ModelSettings,
} from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { appSettingsStore, hydrateAppSettings, resetAllStores } from '@/lib/stores'

import { awarenessTask, resetRetrievalStep } from './close-awareness'
import {
  closeShapeOf,
  openConversation,
  PartCarrier,
  partToolUnion,
  type CloseShape,
} from './conversation'
import { happeningsTask } from './happenings'
import { identityTask } from './identity'
import { loreTask } from './lore'
import type { PartTask } from './progress'
import { readRowTool, searchWorldTool } from './read-tools'
import {
  __setCloseAgentSlots,
  PRODUCTION_CLOSE_SLOTS,
  type CloseAgentSlots,
  type SlotEntry,
} from './slots'
import type { CloseTaskDef } from './task'
import type { PhaseContext } from '../../types'
import {
  openCloseFixture,
  setSceneOf,
  storeModelConfig,
  type CloseFixture,
} from '../__tests__/close-fixture'
import { closeIdsOf, closeLedgerOf, setCloseClusters } from '../close-intermediates'
import { closePhaseContext, drainApplying, stepWith } from './__tests__/agent-loop'

vi.mock('@/lib/ai', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  generateToolStep: vi.fn(),
}))

type CloseKeys = Pick<ModelSettings, 'closeConversation' | 'closeTools'>

const ACTION_ID = 'act_close_shape'
const LORE_PROFILE = 'prof_close_lore'

// Real `prefix_<uuid>` ids: CloseIds.show allocates handles for those only.
const WREN = 'char_00000000-0000-4000-8000-00000000d001'
const TOBIN = 'char_00000000-0000-4000-8000-00000000d002'
const SATCHEL = 'item_00000000-0000-4000-8000-00000000d003'
const LETTER = 'thr_00000000-0000-4000-8000-00000000d004'
const CROSSING = 'hap_00000000-0000-4000-8000-00000000d005'
const TOLL_TALK = 'hap_00000000-0000-4000-8000-00000000d006'
const KNOWS_CROSSING = 'haw_00000000-0000-4000-8000-00000000d007'

// memory/chapter-close.md → Conversations: the prose tasks' 14 tools, first seen first.
const UNION = [
  'read_row',
  'create_lore',
  'update_lore',
  'search_world',
  'update_character',
  'update_faction',
  'update_thread',
  'merge_threads',
  'update_place',
  'update_item',
  'set_keywords',
  'mark_common_knowledge',
  'retire_entity',
  'flag_duplicate',
]
const UNION_WITHOUT_CREATE = [
  'read_row',
  'update_lore',
  'search_world',
  'update_character',
  'update_faction',
  'update_thread',
  'merge_threads',
  'update_place',
  'update_item',
  'set_keywords',
  'mark_common_knowledge',
  'retire_entity',
  'flag_duplicate',
]
const OWN: Readonly<Record<PartTask, readonly string[]>> = {
  lore: ['read_row', 'create_lore', 'update_lore'],
  identity: ['search_world', 'read_row', 'update_character', 'update_faction'],
  threads: ['read_row', 'update_thread', 'merge_threads'],
  upkeep: [
    'search_world',
    'read_row',
    'update_place',
    'update_item',
    'set_keywords',
    'mark_common_knowledge',
  ],
  lifecycle: ['search_world', 'read_row', 'retire_entity', 'flag_duplicate'],
}
const PROSE_ORDER: readonly PartTask[] = ['lore', 'identity', 'threads', 'upkeep', 'lifecycle']

// The production tasks without the code steps, whose range embed needs a model.
const REAL_TASKS: CloseAgentSlots = {
  before: [{ kind: 'task', def: happeningsTask }],
  perPart: PRODUCTION_CLOSE_SLOTS.perPart,
  after: [{ kind: 'task', def: awarenessTask }],
}

const SYSTEM = 'The chapter.'

// A prose task whose halves are the test's own: every stand-in shares one system half.
function standIn<T extends PartTask>(
  task: T,
  over: Partial<Omit<CloseTaskDef, 'task'>> = {},
): SlotEntry<T> {
  return {
    kind: 'task',
    def: {
      tools: [searchWorldTool, readRowTool],
      readFields: {},
      start: async () => ({ show: null, seeds: [] }),
      render: () => ({ system: SYSTEM, user: `# Your task: ${task}` }),
      ...over,
      task,
    },
  }
}

const prose = (...perPart: SlotEntry<PartTask>[]): CloseAgentSlots => ({
  before: [],
  perPart,
  after: [],
})

let fx: CloseFixture
let debug: MockInstance<typeof logger.debug>

function withClose(): void {
  beforeEach(async () => {
    vi.mocked(generateToolStep).mockReset()
    fx = await openCloseFixture()
    debug = vi.spyOn(logger, 'debug')
  })

  afterEach(() => {
    debug.mockRestore()
    __setCloseAgentSlots(undefined)
    resetAllStores()
  })
}

const logged = (kind: string) => debug.mock.calls.filter(([one]) => one === kind)

async function putEntity(
  id: string,
  kind: 'character' | 'item',
  name: string,
  description: string,
): Promise<void> {
  const result = await applyDeltaAction(
    {
      action: {
        kind: 'createEntity',
        source: 'periodic_classifier',
        payload: {
          entry: {
            id,
            branchId: fx.branchId,
            kind,
            name,
            description,
            status: 'active',
            injectionMode: 'auto',
            createdAt: 1,
            updatedAt: 1,
          },
        },
      },
      actionId: 'act_seed_world',
      branchId: fx.branchId,
      entryId: null,
    },
    fx.ctx,
  )
  if (result.status !== 'ok') throw new Error(`seeding ${name} refused: ${result.reason}`)
}

/**
 * Gives every task a start in both parts. Wren and the satchel (no keywords) are in scene at t3 and
 * t7; Tobin is in no scene, named only by t5 and t7. One thread, two happenings, Wren knows one.
 */
async function seedWorld(): Promise<void> {
  await putEntity(WREN, 'character', 'Wren', 'A courier.')
  await putEntity(TOBIN, 'character', 'Tobin', 'A ferryman.')
  await putEntity(SATCHEL, 'item', 'Satchel', 'Worn leather.')
  for (const index of [2, 6]) await setSceneOf(fx, fx.entries[index]!.id, [WREN, SATCHEL])
  const { branchId } = fx
  await fx.ctx.db.insert(threads).values({
    id: LETTER,
    branchId,
    title: 'Deliver the letter',
    status: 'active',
    injectionMode: 'auto',
    createdAt: 1,
    updatedAt: 1,
  })
  await fx.ctx.db.insert(happenings).values([
    {
      id: CROSSING,
      branchId,
      title: 'The night crossing',
      occurredAtEntryId: fx.entries[2]!.id,
      createdAt: 1,
      updatedAt: 1,
    },
    {
      id: TOLL_TALK,
      branchId,
      title: 'Talk of the toll',
      occurredAtEntryId: fx.entries[6]!.id,
      createdAt: 1,
      updatedAt: 1,
    },
  ])
  await fx.ctx.db.insert(happeningAwareness).values({
    id: KNOWS_CROSSING,
    branchId,
    happeningId: CROSSING,
    characterId: WREN,
    learnedAtEntryId: fx.entries[2]!.id,
    decayResistance: 0.4,
    source: 'rode it',
  })
}

// As a save in App Settings leaves the store: lore-mgmt's profile holds these close keys alone.
async function storeCloseKeys(keys: CloseKeys, loreCreateCap = 3): Promise<void> {
  const app = appSettingsStore.getAppSettings()
  const hydrated = await hydrateAppSettings(async () => ({
    providers: app.providers,
    profiles: app.profiles.map((profile) =>
      profile.id === LORE_PROFILE
        ? { ...profile, closeConversation: undefined, closeTools: undefined, ...keys }
        : profile,
    ),
    assignments: app.assignments,
    defaultProviderId: app.defaultProviderId,
    closeLoreCreateCap: loreCreateCap,
    diagnostics: app.diagnostics,
  }))
  if (hydrated.status !== 'ok') throw new Error(`settings refused: ${hydrated.error}`)
}

const PART_BOUNDS: Readonly<Record<1 | 2, readonly (readonly [number, number])[]>> = {
  1: [[0, 6]],
  2: [
    [0, 3],
    [4, 6],
  ],
}

/**
 * A close over t1–t7, in one part or as t1–t4 and t5–t7, whose parked lore-mgmt profile holds
 * `keys`. Wren is c1 and Tobin c2 from the start; `config` changes what the close parks.
 */
async function closeCtx(
  keys: CloseKeys,
  opts: {
    parts?: 1 | 2
    loreCreateCap?: number
    config?: (stored: ResolveModelConfig) => ResolveModelConfig
    abortSignal?: AbortSignal
  } = {},
): Promise<PhaseContext> {
  await storeCloseKeys(keys, opts.loreCreateCap)
  const stored = storeModelConfig()
  const ctx = closePhaseContext(fx, {
    actionId: ACTION_ID,
    range: {
      chapterId: 'chap_close_shape',
      startEntryId: fx.entries[0]!.id,
      endEntryId: fx.entries[6]!.id,
    },
    cuts: PART_BOUNDS[opts.parts ?? 1].map(([first, last], index) => ({
      part: index + 1,
      startEntryId: fx.entries[first]!.id,
      endEntryId: fx.entries[last]!.id,
      tokens: 0,
    })),
    modelConfig: opts.config === undefined ? stored : opts.config(stored),
    abortSignal: opts.abortSignal,
  })
  // What the range embed parks; it takes no part in a close whose rows the test didn't seed.
  setCloseClusters(ctx.intermediates, [[CROSSING, TOLL_TALK]])
  const ids = closeIdsOf(ctx.intermediates)
  ids.show(WREN, 'Wren')
  ids.show(TOBIN, 'Tobin')
  return ctx
}

function replyWith(over: Partial<ToolStep>): ToolStepResult {
  const reply = stepWith([])
  if (reply.status !== 'ok') throw new Error('stepWith answers an ok step')
  return { ...reply, step: { ...reply.step, ...over } }
}

/** The reply a task finishes on: its message's content, or no message at all. */
const endingOn = (content: AssistantModelMessage['content'] | null): ToolStepResult =>
  replyWith({ responseMessages: content === null ? [] : [{ role: 'assistant', content }] })

const finish = (text: string): ToolStepResult => endingOn([{ type: 'text', text }])

// A conversation carrying earlier tasks names the running one in its latest user message; a fresh
// one in its prompt.
function taskOf({ prompt, messages }: ToolStepRequest): string {
  const last = messages.findLast(({ role }) => role === 'user')
  const text = typeof last?.content === 'string' ? last.content : prompt.user
  const task = /^# Your task: (\w+)/.exec(text)?.[1]
  if (task === undefined) throw new Error(`no task heading in ${text.slice(0, 60)}`)
  return task
}

type Reply =
  | ToolStepResult
  | ((request: ToolStepRequest) => ToolStepResult | Promise<ToolStepResult>)

/** Each task's replies in order, across the parts; one with none left finishes on its own line. */
function script(replies: Partial<Record<CloseTask, readonly Reply[]>>): void {
  const left = new Map<string, Reply[]>(
    Object.entries(replies).map(([task, queue]) => [task, [...(queue ?? [])]]),
  )
  vi.mocked(generateToolStep).mockImplementation(async (_target, request) => {
    const task = taskOf(request)
    const reply = left.get(task)?.shift() ?? finish(`${task} is done.`)
    return typeof reply === 'function' ? reply(request) : reply
  })
}

type Sent = {
  task: string
  system: string
  /** The user half that opened the conversation the step went out on. */
  opening: string
  messages: readonly ModelMessage[]
  tools: readonly string[]
  firstCall: boolean
}

const sent = (): Sent[] =>
  vi.mocked(generateToolStep).mock.calls.map(([, request]) => ({
    task: taskOf(request),
    system: request.prompt.system,
    opening: request.prompt.user,
    messages: request.messages,
    tools: Object.keys(request.tools),
    firstCall: request.firstCall,
  }))

const sentBy = (task: CloseTask): Sent[] => sent().filter((call) => call.task === task)

const says = (text: string): ModelMessage => ({
  role: 'assistant',
  content: [{ type: 'text', text }],
})

const searchAs = (toolCallId: string): ToolStepResult =>
  stepWith([{ toolCallId, toolName: 'search_world', input: { query: 'Tobin' } }])
const SEARCH = searchAs('k1')

/** Each message's role, with the id where it is a call or its answer, in the order sent. */
const orderOf = (messages: readonly ModelMessage[]): string[] =>
  messages.flatMap(({ role, content }) =>
    typeof content === 'string'
      ? [role]
      : content.map((part) => ('toolCallId' in part ? `${role} ${part.toolCallId}` : role)),
  )

const WINDOW: ContextWindowFailure = {
  detectedBy: 'check',
  estimate: 9_000,
  providerId: 'prov_close',
  modelId: 'lore-model',
  window: 8_000,
  windowSource: 'configured',
}

// As generateToolStep answers a prompt over the window: a first call fails, a later one stops.
const overflow = ({ firstCall }: ToolStepRequest): ToolStepResult =>
  firstCall
    ? { status: 'failed', error: { tier: 'context-window', ...WINDOW }, recoverable: [] }
    : { status: 'stopped', reason: 'window', failure: WINDOW, recoverable: [] }

const cut = (cause: ReplyCutOffFailure['cause']): ToolStepResult => ({
  status: 'stopped',
  reason: 'cut-off',
  failure: {
    cause,
    outputTokens: 900,
    reasoningTokens: null,
    maxOutput: 16_384,
    window: 8_000,
    providerId: 'prov_close',
    modelId: 'lore-model',
    fromOverride: false,
  },
  recoverable: [],
})

const resets = () => logged('memory.close_conversation_reset').map(([, data]) => data)

describe('closeShapeOf', () => {
  it.each<[string, CloseKeys, CloseShape]>([
    ['neither switch', {}, { conversation: 'split', tools: 'separate' }],
    ['shared alone', { closeTools: 'shared' }, { conversation: 'split', tools: 'shared' }],
    ['single alone', { closeConversation: 'single' }, { conversation: 'single', tools: 'shared' }],
    [
      'single over a stored separate',
      { closeConversation: 'single', closeTools: 'separate' },
      { conversation: 'single', tools: 'shared' },
    ],
  ])('reads %s', (_, keys, shape) => {
    expect(closeShapeOf(keys)).toEqual(shape)
  })
})

describe('partToolUnion', () => {
  const namesOf = (slots: CloseAgentSlots, cap: number): string[] =>
    partToolUnion(slots, cap).map((tool) => tool.name)

  it("holds the prose tasks' 14 tools in canon's order, each once", () => {
    expect(namesOf(PRODUCTION_CLOSE_SLOTS, 3)).toEqual(UNION)
  })

  it('leaves create_lore out at a cap of 0', () => {
    expect(namesOf(PRODUCTION_CLOSE_SLOTS, 0)).toEqual(UNION_WITHOUT_CREATE)
  })

  it('reads the active slots, their code steps and chapter-wide tasks aside', () => {
    const slots: CloseAgentSlots = {
      before: [{ kind: 'task', def: happeningsTask }],
      perPart: [
        { kind: 'code', step: resetRetrievalStep },
        { kind: 'task', def: identityTask },
      ],
      after: [{ kind: 'task', def: awarenessTask }],
    }

    expect(namesOf(slots, 3)).toEqual(OWN.identity)
  })

  it('throws on one name held by two tools', () => {
    const slots = prose(
      standIn('lore', { tools: [readRowTool] }),
      standIn('identity', { tools: [{ ...readRowTool }] }),
    )

    expect(() => partToolUnion(slots, 3)).toThrow('two tools are named read_row')
  })
})

describe('what a close offers its tasks', () => {
  withClose()

  it.each<[string, CloseKeys, (task: PartTask) => readonly string[]]>([
    ['the union under shared tools', { closeTools: 'shared' }, () => UNION],
    ['its own tools with neither switch set', {}, (task) => OWN[task]],
  ])('sends each prose task %s, in a conversation of its own', async (_, keys, offered) => {
    await seedWorld()
    __setCloseAgentSlots(REAL_TASKS)
    const ctx = await closeCtx(keys, { parts: 2 })
    script({})

    const { result } = await drainApplying(ctx, fx)

    expect(result).toEqual({ status: 'completed' })
    const inPart = PROSE_ORDER.map((task) => [task, offered(task), []])
    expect(sent().map(({ task, tools, messages }) => [task, tools, messages])).toEqual([
      ['happenings', ['read_row', 'read_turns', 'merge_happenings'], []],
      ...inPart,
      ...inPart,
      ['awareness', ['read_turns', 'set_pin'], []],
    ])
  })

  it('offers 13 tools when the close may create no lore', async () => {
    await seedWorld()
    __setCloseAgentSlots(REAL_TASKS)
    const ctx = await closeCtx({ closeTools: 'shared' }, { loreCreateCap: 0 })
    script({})

    await drainApplying(ctx, fx)

    // The branch holds no lore row, so Lore has nothing to do and makes no call.
    expect(sent().map(({ task, tools }) => [task, tools])).toEqual([
      ['happenings', ['read_row', 'read_turns', 'merge_happenings']],
      ['identity', UNION_WITHOUT_CREATE],
      ['threads', UNION_WITHOUT_CREATE],
      ['upkeep', UNION_WITHOUT_CREATE],
      ['lifecycle', UNION_WITHOUT_CREATE],
      ['awareness', ['read_turns', 'set_pin']],
    ])
  })

  it('keeps the shape it started with when the profile changes during its first step', async () => {
    await seedWorld()
    __setCloseAgentSlots(REAL_TASKS)
    const ctx = await closeCtx({ closeTools: 'shared' }, { parts: 2 })
    script({
      happenings: [
        async () => {
          await storeCloseKeys({ closeTools: 'separate' })
          return finish('Nothing to merge.')
        },
      ],
    })

    const { result } = await drainApplying(ctx, fx)

    expect(result).toEqual({ status: 'completed' })
    const profile = appSettingsStore.getAppSettings().profiles.find(({ id }) => id === LORE_PROFILE)
    expect(profile?.closeTools).toBe('separate')
    expect(sentBy('lifecycle').map(({ tools }) => tools)).toEqual([UNION, UNION])
  })

  it('keeps one conversation when the profile goes back to split during its first task', async () => {
    __setCloseAgentSlots(prose(standIn('lore'), standIn('identity')))
    const ctx = await closeCtx({ closeConversation: 'single' })
    script({
      lore: [
        async () => {
          await storeCloseKeys({ closeConversation: 'split' })
          return finish('lore is done.')
        },
      ],
    })

    await drainApplying(ctx, fx)

    const profile = appSettingsStore.getAppSettings().profiles.find(({ id }) => id === LORE_PROFILE)
    expect(profile?.closeConversation).toBe('split')
    expect(sentBy('identity')).toMatchObject([{ opening: '# Your task: lore' }])
  })

  it('sends a task its own steps oldest first under split', async () => {
    __setCloseAgentSlots(prose(standIn('lore')))
    const ctx = await closeCtx({})
    script({ lore: [searchAs('l1'), searchAs('l2')] })

    await drainApplying(ctx, fx)

    expect(sentBy('lore').map(({ messages }) => orderOf(messages))).toEqual([
      [],
      ['assistant l1', 'tool l1'],
      ['assistant l1', 'tool l1', 'assistant l2', 'tool l2'],
    ])
  })

  // Only Lore starts on a branch with no row, so each close is one request.
  it.each<[string, CloseKeys, CloseKeys, readonly string[]]>([
    ['shared over an unset profile', { closeTools: 'shared' }, {}, UNION],
    ['single over an unset profile', { closeConversation: 'single' }, {}, UNION],
    ['unset over a shared profile', {}, { closeTools: 'shared' }, OWN.lore],
    ['unset over a single profile', {}, { closeConversation: 'single' }, OWN.lore],
  ])("reads the story override's keys alone: %s", async (_, override, profile, offered) => {
    __setCloseAgentSlots(REAL_TASKS)
    const ctx = await closeCtx(profile, {
      config: (stored) => ({
        ...stored,
        storyModels: {
          'lore-mgmt': { providerId: 'prov_close', modelId: 'lore-model', ...override },
        },
      }),
    })
    script({})

    await drainApplying(ctx, fx)

    expect(sent().map(({ task, tools }) => [task, tools])).toEqual([['lore', offered]])
  })

  it('offers own tools on a config that resolves to no model, whose first step fails', async () => {
    __setCloseAgentSlots(REAL_TASKS)
    const ctx = await closeCtx(
      { closeTools: 'shared' },
      { config: () => ({ providers: [], profiles: [], assignments: {} }) },
    )
    script({ lore: [{ status: 'not-configured', kind: 'no-profile-assigned' }] })

    const { result } = await drainApplying(ctx, fx)

    expect(result).toEqual({
      status: 'failed',
      error: {
        kind: 'config-resolver',
        failure: 'no-profile-assigned',
        target: 'lore-mgmt',
        phaseName: 'agent',
      },
    })
    expect(sent().map(({ tools }) => tools)).toEqual([OWN.lore])
  })
})

describe('a call to an offered tool outside the task', () => {
  withClose()

  const OUTSIDE: ToolStepCall = {
    toolCallId: 'k1',
    toolName: 'update_thread',
    input: { id: 'th1', status: 'resolved', turns: ['t3'], why: 'The letter is delivered.' },
  }

  async function runIdentity(replies: readonly Reply[], parts: 1 | 2 = 1) {
    await seedWorld()
    __setCloseAgentSlots(REAL_TASKS)
    const ctx = await closeCtx({ closeTools: 'shared' }, { parts })
    script({ identity: replies })
    const { events, result } = await drainApplying(ctx, fx)
    expect(result).toEqual({ status: 'completed' })
    return { events, ledger: closeLedgerOf(ctx.intermediates) }
  }

  it("is refused naming the task's own tools, logged once and recorded nowhere", async () => {
    const { events, ledger } = await runIdentity([stepWith([OUTSIDE])])

    const [, second] = sentBy('identity')
    expect(second!.messages.at(-1)).toEqual({
      role: 'tool',
      content: [
        {
          type: 'tool-result',
          toolCallId: 'k1',
          toolName: 'update_thread',
          output: {
            type: 'json',
            value: {
              result: 'rejected',
              reason:
                "update_thread is not one of this task's tools; this task's tools are search_world, read_row, update_character, update_faction",
            },
          },
        },
      ],
    })
    // The close's only call: it counts as one, though the ledger holds none.
    expect(ledger).toEqual({ calls: [], stopped: [], noToolCalls: false })
    expect(logged('memory.close_tool_outside_task')).toEqual([
      [
        'memory.close_tool_outside_task',
        { task: 'identity', part: 1, tool: 'update_thread' },
        { actionId: ACTION_ID },
      ],
    ])
    expect(logged('memory.close_tool_call_invalid')).toEqual([])
    expect(events.filter(({ type }) => type === 'delta_group_emitted')).toEqual([])
    const [thread] = await fx.ctx.db
      .select({ status: threads.status })
      .from(threads)
      .where(eq(threads.id, LETTER))
    expect(thread?.status).toBe('active')
  })

  it('is logged with the part it was made in', async () => {
    await runIdentity([finish('identity is done.'), stepWith([OUTSIDE])], 2)

    expect(logged('memory.close_tool_outside_task').map(([, data]) => data)).toStrictEqual([
      { task: 'identity', part: 2, tool: 'update_thread' },
    ])
  })

  it('spends a step: a task that only makes such calls stops at its budget of 64', async () => {
    const { ledger } = await runIdentity(Array.from({ length: 64 }, () => stepWith([OUTSIDE])))

    expect(sentBy('identity')).toHaveLength(64)
    expect(ledger).toEqual({
      calls: [],
      stopped: [{ task: 'identity', part: 1, reason: 'budget' }],
      noToolCalls: false,
    })
  })

  // The SDK answers a malformed call itself, so it never reaches the task's own list.
  it('is not what an invalid call to the same tool is logged as', async () => {
    await runIdentity([
      replyWith({
        invalidCalls: [
          {
            toolCallId: 'k1',
            toolName: 'update_thread',
            detail: 'Invalid input for update_thread',
          },
        ],
        responseMessages: [
          {
            role: 'assistant',
            content: [
              { type: 'tool-call', toolCallId: 'k1', toolName: 'update_thread', input: {} },
            ],
          },
          {
            role: 'tool',
            content: [
              {
                type: 'tool-result',
                toolCallId: 'k1',
                toolName: 'update_thread',
                output: { type: 'error-text', value: 'Invalid input for update_thread' },
              },
            ],
          },
        ],
      }),
    ])

    expect(logged('memory.close_tool_outside_task')).toEqual([])
    expect(logged('memory.close_tool_call_invalid')).toEqual([
      [
        'memory.close_tool_call_invalid',
        {
          task: 'identity',
          part: 1,
          tool: 'update_thread',
          detail: 'Invalid input for update_thread',
        },
        { actionId: ACTION_ID },
      ],
    ])
  })
})

describe('PartCarrier', () => {
  const LORE: PromptHalves = { system: SYSTEM, user: '# Your task: lore' }
  const IDENTITY: PromptHalves = { system: SYSTEM, user: '# Your task: identity' }

  it('hands a cause out once, to the task that starts fresh', () => {
    const carrier = new PartCarrier()
    carrier.clear({ trigger: 'prior-stop', stopReason: 'budget' })

    expect(carrier.join(IDENTITY)).toEqual({
      conversation: { system: SYSTEM, openingUser: '# Your task: identity', tail: [] },
      carried: false,
      reset: { trigger: 'prior-stop', stopReason: 'budget' },
    })
    expect(carrier.join(IDENTITY).reset).toBeUndefined()
  })

  // The SDK's message content is a string or parts.
  it('carries a finish whose content is a bare string', () => {
    const carrier = new PartCarrier()
    carrier.finish(openConversation(LORE), [{ role: 'assistant', content: 'Nothing to change.' }])

    expect(carrier.join(IDENTITY)).toEqual({
      conversation: {
        system: SYSTEM,
        openingUser: '# Your task: lore',
        tail: [
          { role: 'assistant', content: 'Nothing to change.' },
          { role: 'user', content: '# Your task: identity' },
        ],
      },
      carried: true,
      reset: undefined,
    })
  })

  it('carries a finish that answers after reasoning left in its text, whole', () => {
    const carrier = new PartCarrier()
    const reply = says('<think>Not lore.</think>\n\nNothing to change.')
    carrier.finish(openConversation(LORE), [reply])

    expect(carrier.join(IDENTITY)).toMatchObject({
      carried: true,
      conversation: { tail: [reply, { role: 'user', content: '# Your task: identity' }] },
    })
  })

  it('hands the conversation to one task, which gives it back by finishing', () => {
    const carrier = new PartCarrier()
    carrier.finish(openConversation(LORE), [says('Done.')])

    expect(carrier.join(IDENTITY).carried).toBe(true)
    expect(carrier.join(IDENTITY)).toEqual({
      conversation: openConversation(IDENTITY),
      carried: false,
      reset: undefined,
    })
  })
})

describe('one conversation per part under single', () => {
  withClose()

  const SINGLE: CloseKeys = { closeConversation: 'single' }

  it("sends each prose task on its part's conversation, and opens a new one in the next part", async () => {
    await seedWorld()
    __setCloseAgentSlots(REAL_TASKS)
    const ctx = await closeCtx(SINGLE, { parts: 2 })
    script({
      lore: [
        stepWith([
          {
            toolCallId: 'k1',
            toolName: 'create_lore',
            input: {
              title: 'The night ferry',
              body: 'It runs when old Tobin says it runs.',
              turns: ['t3'],
              why: 'The innkeeper says so.',
            },
          },
        ]),
        finish('Lore is up to date.'),
      ],
    })

    const { result } = await drainApplying(ctx, fx)

    expect(result).toEqual({ status: 'completed' })
    const calls = sent()
    expect(calls.map(({ task }) => task)).toEqual([
      'happenings',
      'lore',
      ...PROSE_ORDER,
      ...PROSE_ORDER,
      'awareness',
    ])
    const parts = [calls.slice(1, 7), calls.slice(7, 12)]
    for (const [opening, ...later] of parts) {
      expect(opening.messages).toEqual([])
      expect(opening.opening).toMatch(/^# Your task: lore\n/)
      expect(opening.tools).toEqual(UNION)
      let held = opening.messages
      for (const call of later) {
        expect([call.system, call.opening, call.tools]).toEqual([
          opening.system,
          opening.opening,
          UNION,
        ])
        expect(call.messages.length).toBeGreaterThan(held.length)
        expect(call.messages.slice(0, held.length)).toEqual(held)
        held = call.messages
      }
    }
    expect(parts[1]![0]!.system).not.toBe(parts[0]![0]!.system)
    // Lore's call and its answer, its closing message, then the next task's user half.
    const identity = parts[0]![2]!
    expect(identity.messages.map(({ role }) => role)).toEqual([
      'assistant',
      'tool',
      'assistant',
      'user',
    ])
    expect(identity.messages.slice(-2)).toEqual([
      says('Lore is up to date.'),
      { role: 'user', content: expect.stringMatching(/^# Your task: identity\n/) },
    ])
    expect(calls.flatMap(({ messages }) => messages).map(({ role }) => role)).not.toContain(
      'system',
    )
    expect(
      [calls[0]!, calls.at(-1)!].map(({ task, tools, messages }) => [task, tools, messages]),
    ).toEqual([
      ['happenings', ['read_row', 'read_turns', 'merge_happenings'], []],
      ['awareness', ['read_turns', 'set_pin'], []],
    ])
    expect(resets()).toEqual([])
  })

  it('marks the shared prefix for caching on every step, a carried one too', async () => {
    __setCloseAgentSlots(prose(standIn('lore'), standIn('identity')))
    const ctx = await closeCtx(SINGLE)
    script({ identity: [SEARCH] })

    await drainApplying(ctx, fx)

    const marked = { actionId: ACTION_ID, cacheSystemPrefix: true }
    expect(vi.mocked(generateToolStep).mock.calls.map((call) => call[4])).toEqual([
      marked,
      marked,
      marked,
    ])
  })

  it('appends nothing for a task with nothing to start from', async () => {
    __setCloseAgentSlots(
      prose(standIn('lore'), standIn('identity', { start: async () => null }), standIn('threads')),
    )
    const ctx = await closeCtx(SINGLE)
    script({})

    await drainApplying(ctx, fx)

    expect(sent().map(({ task, tools }) => [task, tools])).toEqual([
      ['lore', ['search_world', 'read_row']],
      ['threads', ['search_world', 'read_row']],
    ])
    expect(sentBy('threads')[0]!.messages).toEqual([
      says('lore is done.'),
      { role: 'user', content: '# Your task: threads' },
    ])
    expect(resets()).toEqual([])
  })

  // Wren is in the part's scene and no place or item, so Upkeep's start leaves her out.
  it('leaves a row Identity read unread in Upkeep, though its conversation holds the read', async () => {
    await seedWorld()
    __setCloseAgentSlots(REAL_TASKS)
    const ctx = await closeCtx(SINGLE)
    script({
      identity: [stepWith([{ toolCallId: 'k1', toolName: 'read_row', input: { id: 'c1' } }])],
      upkeep: [
        stepWith([
          {
            toolCallId: 'k2',
            toolName: 'set_keywords',
            input: { id: 'c1', add: ['courier'], turns: ['t3'], why: 'She carries the letter.' },
          },
        ]),
      ],
    })

    await drainApplying(ctx, fx)

    expect(JSON.stringify(sentBy('upkeep')[0]!.messages)).toContain('"toolName":"read_row"')
    expect(
      closeLedgerOf(ctx.intermediates)?.calls.map(({ task, tool, result, reason }) => [
        task,
        tool,
        result,
        reason,
      ]),
    ).toEqual([
      ['identity', 'read_row', 'ok', undefined],
      ['upkeep', 'set_keywords', 'rejected', 'unread'],
    ])
  })

  it.each<['budget' | 'cut-off' | 'window', readonly Reply[]]>([
    ['budget', Array.from({ length: 64 }, () => SEARCH)],
    ['cut-off', [cut('max-output')]],
    ['window', [SEARCH, overflow]],
  ])('starts the next task fresh after a %s stop, and logs it there', async (reason, replies) => {
    __setCloseAgentSlots(prose(standIn('lore'), standIn('identity')))
    const ctx = await closeCtx(SINGLE)
    script({ lore: replies })

    const { result } = await drainApplying(ctx, fx)

    expect(result).toEqual({ status: 'completed' })
    expect(closeLedgerOf(ctx.intermediates)?.stopped).toEqual([{ task: 'lore', part: 1, reason }])
    expect(sentBy('identity')).toMatchObject([{ opening: '# Your task: identity', messages: [] }])
    expect(logged('memory.close_conversation_reset')).toStrictEqual([
      [
        'memory.close_conversation_reset',
        { task: 'identity', part: 1, trigger: 'prior-stop', stopReason: reason },
        { actionId: ACTION_ID },
      ],
    ])
  })

  it('keeps the stop for the task after one with nothing to start from', async () => {
    __setCloseAgentSlots(
      prose(standIn('lore'), standIn('identity', { start: async () => null }), standIn('threads')),
    )
    const ctx = await closeCtx(SINGLE)
    script({ lore: [cut('max-output')] })

    await drainApplying(ctx, fx)

    expect(sentBy('threads')).toMatchObject([{ opening: '# Your task: threads', messages: [] }])
    expect(resets()).toStrictEqual([
      { task: 'threads', part: 1, trigger: 'prior-stop', stopReason: 'cut-off' },
    ])
  })

  // The stand-ins share one system half across parts, so only the carrier keeps the parts apart.
  it("logs nothing for a stop in a part's last prose task, in the next part either", async () => {
    __setCloseAgentSlots(prose(standIn('lore'), standIn('identity')))
    const ctx = await closeCtx(SINGLE, { parts: 2 })
    script({ identity: [cut('max-output')] })

    await drainApplying(ctx, fx)

    expect(closeLedgerOf(ctx.intermediates)?.stopped).toEqual([
      { task: 'identity', part: 1, reason: 'cut-off' },
    ])
    expect(sent().map(({ task, messages }) => [task, messages.length])).toEqual([
      ['lore', 0],
      ['identity', 2],
      ['lore', 0],
      ['identity', 2],
    ])
    expect(resets()).toEqual([])
  })

  it.each<[string, AssistantModelMessage['content'] | null]>([
    ['only blank text', [{ type: 'text', text: ' \n' }]],
    ['a blank bare string', ' \n'],
    ['reasoning alone', [{ type: 'reasoning', text: 'Nothing here is lore.' }]],
    ['reasoning alone, as text', [{ type: 'text', text: '<think>Not lore.</think>\n\n' }]],
    [
      'reasoning whose opening tag the prompt held',
      [{ type: 'text', text: 'Not lore.\n</think>\n' }],
    ],
    ['no model message', null],
  ])('starts the next task fresh after a finish with %s', async (_, content) => {
    __setCloseAgentSlots(prose(standIn('lore'), standIn('identity')))
    const ctx = await closeCtx(SINGLE)
    script({ lore: [endingOn(content)] })

    await drainApplying(ctx, fx)

    expect(sentBy('identity')).toMatchObject([{ opening: '# Your task: identity', messages: [] }])
    expect(resets()).toStrictEqual([{ task: 'identity', part: 1, trigger: 'empty-finish' }])
    expect(closeLedgerOf(ctx.intermediates)?.stopped).toEqual([])
  })

  it.each<[string, readonly Reply[], object]>([
    [
      'stop',
      [searchAs('i1'), searchAs('i2'), cut('max-output')],
      { trigger: 'prior-stop', stopReason: 'cut-off' },
    ],
    ['empty finish', [searchAs('i1'), searchAs('i2'), endingOn(null)], { trigger: 'empty-finish' }],
  ])("drops earlier tasks' turns after a carried task's %s", async (_, replies, reset) => {
    __setCloseAgentSlots(prose(standIn('lore'), standIn('identity'), standIn('threads')))
    const ctx = await closeCtx(SINGLE)
    script({ lore: [searchAs('l1'), searchAs('l2')], identity: replies })

    await drainApplying(ctx, fx)

    const lore = ['assistant l1', 'tool l1', 'assistant l2', 'tool l2']
    expect(sentBy('lore').map(({ messages }) => orderOf(messages))).toEqual([
      [],
      lore.slice(0, 2),
      lore,
    ])
    const joined = [...lore, 'assistant', 'user']
    expect(sentBy('identity').map(({ messages }) => orderOf(messages))).toEqual([
      joined,
      [...joined, 'assistant i1', 'tool i1'],
      [...joined, 'assistant i1', 'tool i1', 'assistant i2', 'tool i2'],
    ])
    expect(sentBy('threads')).toMatchObject([{ opening: '# Your task: threads', messages: [] }])
    expect(resets()).toStrictEqual([{ task: 'threads', part: 1, ...reset }])
  })

  it('starts a task with another system half on its own, logged before its first step', async () => {
    __setCloseAgentSlots(
      prose(
        standIn('lore'),
        standIn('identity', {
          render: () => ({ system: 'Another half.', user: '# Your task: identity' }),
        }),
      ),
    )
    const ctx = await closeCtx(SINGLE)
    script({})

    await drainApplying(ctx, fx)

    expect(sentBy('identity')).toMatchObject([
      { system: 'Another half.', opening: '# Your task: identity', messages: [] },
    ])
    expect(resets()).toStrictEqual([{ task: 'identity', part: 1, trigger: 'system-diverged' }])
    const [loreStep, identityStep] = vi.mocked(generateToolStep).mock.invocationCallOrder
    const at = debug.mock.calls.findIndex(([kind]) => kind === 'memory.close_conversation_reset')
    const resetOrder = debug.mock.invocationCallOrder[at]!
    expect(resetOrder).toBeGreaterThan(loreStep!)
    expect(resetOrder).toBeLessThan(identityStep!)
  })
})

describe('a carried conversation that outgrows the window', () => {
  withClose()

  const SINGLE: CloseKeys = { closeConversation: 'single' }
  const steps = (count: number): ToolStepResult[] => Array.from({ length: count }, () => SEARCH)
  const stopped = (ctx: PhaseContext) => closeLedgerOf(ctx.intermediates)?.stopped

  // Lore opens the part's conversation, so Identity, scripted, runs on a carried one.
  async function runCarried(
    identity: readonly Reply[],
    ...after: SlotEntry<PartTask>[]
  ): Promise<{ ctx: PhaseContext } & Awaited<ReturnType<typeof drainApplying>>> {
    __setCloseAgentSlots(prose(standIn('lore'), standIn('identity'), ...after))
    const ctx = await closeCtx(SINGLE)
    script({ identity })
    return { ctx, ...(await drainApplying(ctx, fx)) }
  }

  const TASK_START = { task: 'identity', part: 1, trigger: 'task-start' }
  const midTask = (step: number) => ({ task: 'identity', part: 1, trigger: 'mid-task', step })

  it("starts over on the task's own prompt when its first step overflows, all 64 steps left", async () => {
    const { ctx, result } = await runCarried([overflow, ...steps(64)])

    expect(result).toEqual({ status: 'completed' })
    const calls = sentBy('identity')
    expect(calls).toHaveLength(65)
    expect(calls[0]).toMatchObject({ opening: '# Your task: lore', firstCall: false })
    expect(calls[0]!.messages).toEqual([
      says('lore is done.'),
      { role: 'user', content: '# Your task: identity' },
    ])
    expect(calls[1]).toMatchObject({
      system: SYSTEM,
      opening: '# Your task: identity',
      messages: [],
      firstCall: true,
    })
    expect(calls.slice(2).filter(({ firstCall }) => firstCall)).toEqual([])
    expect(resets()).toStrictEqual([TASK_START])
    expect(stopped(ctx)).toEqual([{ task: 'identity', part: 1, reason: 'budget' }])
  })

  it('fails the close when the prompt overflows on its own too', async () => {
    const { ctx, result } = await runCarried([overflow, overflow], standIn('threads'))

    expect(result).toEqual({
      status: 'failed',
      error: { kind: 'context-window', target: 'lore-mgmt', ...WINDOW },
    })
    expect(sent().map(({ task, firstCall }) => [task, firstCall])).toEqual([
      ['lore', true],
      ['identity', false],
      ['identity', true],
    ])
    expect(resets()).toStrictEqual([TASK_START])
    expect(stopped(ctx)).toEqual([])
  })

  it('starts a task over from the rows as they stand when a later step overflows', async () => {
    await seedWorld()
    __setCloseAgentSlots(
      prose({ kind: 'task', def: loreTask }, { kind: 'task', def: identityTask }),
    )
    const describeAs = (toolCallId: string, id: string, description: string): ToolStepCall => ({
      toolCallId,
      toolName: 'update_character',
      input: { id, description, turns: ['t3'], why: 'The crossing shows it.' },
    })
    script({
      identity: [
        stepWith([describeAs('k1', 'c1', 'A courier past the toll.')]),
        // Tobin is in no scene, so the start never seeds him: he counts as read by this call alone.
        stepWith([
          { toolCallId: 'k2', toolName: 'read_row', input: { id: 'c2' } },
          describeAs('k3', 'c2', 'The ferryman of Harrow.'),
        ]),
        overflow,
        stepWith([
          describeAs('k4', 'c2', 'A wary ferryman.'),
          describeAs('k5', 'c1', 'A courier with a sealed letter.'),
        ]),
      ],
    })
    const ctx = await closeCtx(SINGLE)

    const { result } = await drainApplying(ctx, fx)

    expect(result).toEqual({ status: 'completed' })
    const calls = sentBy('identity')
    expect(calls.map(({ firstCall }) => firstCall)).toEqual([false, false, false, false, false])
    const again = calls[3]!
    expect(again.messages).toEqual([])
    expect(again.opening).toMatch(/^# Your task: identity\n/)
    expect(again.opening).toContain('## c1: Wren\n- description: "A courier past the toll."')
    expect(again.opening).toContain(
      '# Writes so far\nWhat this close has written, in earlier tasks:\n- update_character Wren (c1): description\n- update_character Tobin (c2): description',
    )
    expect(resets()).toStrictEqual([midTask(3)])
    expect(
      closeLedgerOf(ctx.intermediates)?.calls.map(({ tool, rows, result: end, reason }) => [
        tool,
        rows[0]?.name,
        end,
        reason,
      ]),
    ).toEqual([
      ['update_character', 'Wren', 'ok', undefined],
      ['read_row', 'Tobin', 'ok', undefined],
      ['update_character', 'Tobin', 'ok', undefined],
      ['update_character', 'Tobin', 'rejected', 'unread'],
      ['update_character', 'Wren', 'ok', undefined],
    ])
  })

  it('counts 64 executed steps across a mid-task reset, the overflowed attempt aside', async () => {
    const { ctx } = await runCarried([...steps(2), overflow, ...steps(62)])

    expect(sentBy('identity')).toHaveLength(65)
    expect(resets()).toStrictEqual([midTask(3)])
    expect(stopped(ctx)).toEqual([{ task: 'identity', part: 1, reason: 'budget' }])
  })

  it('runs step 64 again after an overflow on it, then stops at the budget', async () => {
    const { ctx } = await runCarried([...steps(63), overflow, SEARCH])

    const calls = sentBy('identity')
    expect(calls).toHaveLength(65)
    expect(calls.at(-1)).toMatchObject({ opening: '# Your task: identity', messages: [] })
    expect(resets()).toStrictEqual([midTask(64)])
    expect(stopped(ctx)).toEqual([{ task: 'identity', part: 1, reason: 'budget' }])
  })

  // A start whose first run has something to show, and whose re-run is the test's `second`.
  function startsTwice(second: () => ReturnType<CloseTaskDef['start']>): CloseTaskDef['start'] {
    let starts = 0
    return async () => {
      starts += 1
      return starts === 1 ? { show: null, seeds: [] } : second()
    }
  }

  it('hands the next task the conversation a reset opened, not the one it dropped', async () => {
    await runCarried([overflow], standIn('threads'))

    expect(sentBy('threads')).toMatchObject([
      {
        opening: '# Your task: identity',
        messages: [says('identity is done.'), { role: 'user', content: '# Your task: threads' }],
      },
    ])
  })

  it('finishes a task whose fresh start has nothing left, with no further log', async () => {
    __setCloseAgentSlots(
      prose(
        standIn('lore'),
        standIn('identity', { start: startsTwice(async () => null) }),
        standIn('threads'),
      ),
    )
    const ctx = await closeCtx(SINGLE)
    script({ identity: [SEARCH, overflow] })

    const { result } = await drainApplying(ctx, fx)

    expect(result).toEqual({ status: 'completed' })
    expect(sentBy('identity')).toHaveLength(2)
    expect(sentBy('threads')).toMatchObject([{ opening: '# Your task: threads', messages: [] }])
    expect(resets()).toStrictEqual([midTask(2)])
    expect(stopped(ctx)).toEqual([])
  })

  it('stops the task as window on a second overflow, so it resets at most once', async () => {
    const { ctx, result } = await runCarried([SEARCH, overflow, overflow], standIn('threads'))

    expect(result).toEqual({ status: 'completed' })
    expect(sentBy('identity')).toHaveLength(3)
    expect(stopped(ctx)).toEqual([{ task: 'identity', part: 1, reason: 'window' }])
    expect(resets()).toStrictEqual([
      midTask(2),
      { task: 'threads', part: 1, trigger: 'prior-stop', stopReason: 'window' },
    ])
  })

  // The last entry in the run: a null start read as a finish would complete the close.
  it.each([
    ['rows', false],
    ['nothing', true],
  ] as const)(
    'ends cancelled when the abort fires while the start re-runs and shows %s',
    async (_, empty) => {
      const controller = new AbortController()
      const start = startsTwice(async () => {
        controller.abort()
        return empty ? null : { show: null, seeds: [] }
      })
      __setCloseAgentSlots(prose(standIn('lore'), standIn('identity', { start })))
      const ctx = await closeCtx(SINGLE, { abortSignal: controller.signal })
      script({ identity: [SEARCH, overflow] })

      const { result } = await drainApplying(ctx, fx)

      expect(result).toEqual({ status: 'aborted' })
      expect(sentBy('identity')).toHaveLength(2)
      expect(stopped(ctx)).toEqual([])
    },
  )

  it('yields the retried attempts of a step it then resets on', async () => {
    const { events } = await runCarried([
      {
        status: 'stopped',
        reason: 'window',
        failure: WINDOW,
        recoverable: [{ tier: 'provider', reason: 'timeout', detail: 'slow' }],
      },
    ])

    expect(resets()).toStrictEqual([TASK_START])
    expect(events.filter(({ type }) => type === 'recoverable_error')).toEqual([
      { type: 'recoverable_error', error: { kind: 'provider', reason: 'timeout', detail: 'slow' } },
    ])
  })

  it('holds only the stops in the report, and one start a task, across a reset of each kind', async () => {
    __setCloseAgentSlots(
      prose(
        standIn('lore'),
        standIn('identity'),
        standIn('threads'),
        standIn('upkeep'),
        standIn('lifecycle', {
          render: (_start, { part }) => ({
            system: part === 2 ? 'Another half.' : SYSTEM,
            user: '# Your task: lifecycle',
          }),
        }),
      ),
    )
    const ctx = await closeCtx(SINGLE, { parts: 2 })
    script({
      lore: [finish('Lore is up to date.'), endingOn(null)],
      identity: [overflow],
      threads: [SEARCH, overflow],
      upkeep: [cut('max-output')],
    })

    const { events, result } = await drainApplying(ctx, fx)

    expect(result).toEqual({ status: 'completed' })
    expect(resets()).toStrictEqual([
      { task: 'identity', part: 1, trigger: 'task-start' },
      { task: 'threads', part: 1, trigger: 'mid-task', step: 2 },
      { task: 'lifecycle', part: 1, trigger: 'prior-stop', stopReason: 'cut-off' },
      { task: 'identity', part: 2, trigger: 'empty-finish' },
      { task: 'lifecycle', part: 2, trigger: 'system-diverged' },
    ])
    expect(stopped(ctx)).toEqual([{ task: 'upkeep', part: 1, reason: 'cut-off' }])
    expect(
      events.flatMap((event) =>
        event.type === 'close_task_start' ? [[event.task, event.part]] : [],
      ),
    ).toEqual([1, 2].flatMap((part) => PROSE_ORDER.map((task) => [task, part])))
  })

  describe('a reply cut off at the window', () => {
    it('starts a carried task over on its first step, as an overflow of the prompt does', async () => {
      const { ctx } = await runCarried([cut('window')])

      expect(sentBy('identity').map(({ opening, firstCall }) => [opening, firstCall])).toEqual([
        ['# Your task: lore', false],
        ['# Your task: identity', true],
      ])
      expect(resets()).toStrictEqual([TASK_START])
      expect(stopped(ctx)).toEqual([])
    })

    it('starts a carried task over on a later step', async () => {
      const { ctx } = await runCarried([...steps(2), cut('window')])

      expect(sentBy('identity').at(-1)).toMatchObject({
        opening: '# Your task: identity',
        messages: [],
        firstCall: false,
      })
      expect(resets()).toStrictEqual([midTask(3)])
      expect(stopped(ctx)).toEqual([])
    })

    it('stops the task on a second cut, where a second overflow of the prompt fails the close', async () => {
      const { ctx, result } = await runCarried([overflow, cut('window')])

      expect(result).toEqual({ status: 'completed' })
      expect(resets()).toStrictEqual([TASK_START])
      expect(stopped(ctx)).toEqual([{ task: 'identity', part: 1, reason: 'cut-off' }])
    })

    it.each(['max-output', 'content-filter', 'unknown'] as const)(
      'stops a carried task on a cut whose cause is %s',
      async (cause) => {
        const { ctx } = await runCarried([cut(cause)])

        expect(sentBy('identity')).toHaveLength(1)
        expect(resets()).toEqual([])
        expect(stopped(ctx)).toEqual([{ task: 'identity', part: 1, reason: 'cut-off' }])
      },
    )

    it('stops a task on a conversation of its own', async () => {
      __setCloseAgentSlots(prose(standIn('lore')))
      const ctx = await closeCtx(SINGLE)
      script({ lore: [cut('window')] })

      await drainApplying(ctx, fx)

      expect(sentBy('lore')).toHaveLength(1)
      expect(resets()).toEqual([])
      expect(stopped(ctx)).toEqual([{ task: 'lore', part: 1, reason: 'cut-off' }])
    })
  })
})
