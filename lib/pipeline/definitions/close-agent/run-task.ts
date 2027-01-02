import type { JSONValue, ModelMessage, ToolModelMessage } from 'ai'

import type { GroupOutcome } from '@/lib/actions/types'
import { generateToolStep, type PromptHalves, type ToolStep, type ToolStepCall } from '@/lib/ai'
import { logger } from '@/lib/diagnostics'

import { createReadSet } from './common-checks'
import {
  openConversation,
  outgrewWindow,
  PartCarrier,
  type ConversationReset,
  type TaskStopReason,
} from './conversation'
import { dispatchToolCall, type DispatchContext, type ToolAnswer } from './dispatch'
import type { CloseIds } from './ids'
import { ownToolsOf } from './lore-tools'
import type { CloseTaskDef, TaskRunContext, TaskStart } from './task'
import { toolStepTools, type CloseTool } from './tool'
import { modelAnswer } from './verdict'
import { retriedAttemptEvents, toPipelineError } from '../../call-error'
import type { PhaseEmittedEvent, PipelineError } from '../../types'
import { CLOSE_TARGET, CLOSE_PHASE } from '../intermediates'

const TARGET = CLOSE_TARGET

/** chapter-close.md → When a task stops: the steps a task gets per part. */
export const CLOSE_TASK_STEP_BUDGET = 64

export type TaskEnd =
  | { status: 'finished' }
  | { status: 'stopped'; reason: TaskStopReason }
  | { status: 'aborted' }
  | { status: 'failed'; error: PipelineError }

const NOT_JSON = Symbol('not JSON')

// The value as JSON sends it: an undefined property is absent, as JSON.stringify leaves it out;
// undefined anywhere else, a non-finite number or a non-plain object is no JSON at all.
function plainJson(value: unknown): JSONValue | typeof NOT_JSON {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number') return Number.isFinite(value) ? value : NOT_JSON
  if (Array.isArray(value)) {
    const items = value.map(plainJson)
    return items.includes(NOT_JSON) ? NOT_JSON : (items as JSONValue[])
  }
  if (typeof value !== 'object') return NOT_JSON
  const proto: unknown = Object.getPrototypeOf(value)
  if (proto !== Object.prototype && proto !== null) return NOT_JSON
  const entries: [string, JSONValue][] = []
  for (const [key, item] of Object.entries(value)) {
    if (item === undefined) continue
    const json = plainJson(item)
    if (json === NOT_JSON) return NOT_JSON
    entries.push([key, json])
  }
  // fromEntries defines own keys, so a `__proto__` key stays a key and sets no prototype.
  return Object.fromEntries(entries)
}

// The SDK refuses a non-JSON tool result only when the next step builds its prompt, as a
// provider error; the fault is the tool's, so it fails here, naming the tool.
function resultOutput(
  toolName: string,
  output: unknown,
): { type: 'text'; value: string } | { type: 'json'; value: JSONValue } {
  if (typeof output === 'string') return { type: 'text', value: output }
  const value = plainJson(output)
  if (value === NOT_JSON) throw new Error(`close tool ${toolName} answered a value that isn't JSON`)
  return { type: 'json', value }
}

function toolMessage(answers: readonly ToolAnswer[]): ToolModelMessage {
  return {
    role: 'tool',
    content: answers.map(({ toolCallId, toolName, output }) => ({
      type: 'tool-result' as const,
      toolCallId,
      toolName,
      output: resultOutput(toolName, output),
    })),
  }
}

// Each call's place among the calls; an id the model repeated has one place per call.
function callPlaces(messages: readonly ModelMessage[]): {
  of: Map<string, number[]>
  count: number
} {
  const of = new Map<string, number[]>()
  let count = 0
  for (const message of messages) {
    if (message.role !== 'assistant' || typeof message.content === 'string') continue
    for (const part of message.content) {
      if (part.type !== 'tool-call') continue
      of.set(part.toolCallId, [...(of.get(part.toolCallId) ?? []), count])
      count++
    }
  }
  return { of, count }
}

// chapter-close.md → Conversations: the model's message goes back as returned, then one tool
// message in call order, since a template may label results by tool name alone, not call id.
function stepMessages(
  responseMessages: ToolStep['responseMessages'],
  answers: readonly ToolAnswer[],
  validIds: ReadonlySet<string>,
): ModelMessage[] {
  const kept: ModelMessage[] = responseMessages.filter((message) => message.role !== 'tool')
  const sdkAnswers = responseMessages.filter((message) => message.role === 'tool')
  const places = callPlaces(kept)
  // Under a repeated id the SDK gives every call the first one's input. A valid first call is the
  // driver's to answer, so the SDK's answers there go; an invalid one keeps the SDK's first error.
  const repeated = (id: string): boolean => (places.of.get(id)?.length ?? 0) > 1
  const sdkKept = new Set<string>()
  const sdkParts = sdkAnswers
    .flatMap((message) => message.content)
    .filter((part) => {
      if (part.type !== 'tool-result' || !repeated(part.toolCallId)) return true
      if (validIds.has(part.toolCallId) || sdkKept.has(part.toolCallId)) return false
      sdkKept.add(part.toolCallId)
      return true
    })
  const parts = [...sdkParts, ...(answers.length === 0 ? [] : toolMessage(answers).content)]
  if (parts.length === 0) return kept
  const answered = new Map<string, number>()
  // The nth answer to an id takes that id's nth place.
  const ranked = parts.map((part) => {
    if (part.type !== 'tool-result') return { part, rank: places.count }
    const nth = answered.get(part.toolCallId) ?? 0
    answered.set(part.toolCallId, nth + 1)
    return { part, rank: places.of.get(part.toolCallId)?.[nth] ?? places.count }
  })
  // Array sort is stable: an id outside the calls keeps its place after them.
  const content = ranked.sort((a, b) => a.rank - b.rank).map(({ part }) => part)
  // As the SDK's own merge does: the first tool message's provider options carry over.
  const providerOptions = sdkAnswers[0]?.providerOptions
  const tool: ToolModelMessage = {
    role: 'tool',
    content,
    ...(providerOptions === undefined ? {} : { providerOptions }),
  }
  const at = kept.findLastIndex((message) => message.role === 'assistant')
  return [...kept.slice(0, at + 1), tool, ...kept.slice(at + 1)]
}

type CallRef = Pick<ToolStepCall, 'toolCallId' | 'toolName'>

function refused(call: CallRef, reason: string, ids: CloseIds): ToolAnswer {
  return {
    toolCallId: call.toolCallId,
    toolName: call.toolName,
    output: modelAnswer({ result: 'rejected', reason, landed: [], skippedFields: [] }, {}, ids),
  }
}

// chapter-close.md → Conversations (closeTools).
const outsideTask = (call: CallRef, own: readonly CloseTool[], ids: CloseIds): ToolAnswer =>
  refused(
    call,
    `${call.toolName} is not one of this task's tools; this task's tools are ${own.map(({ name }) => name).join(', ')}`,
    ids,
  )

// The SDK gives every call under one id the first one's input, so a repeat would run it twice.
const repeatedId = (call: CallRef, ids: CloseIds): ToolAnswer =>
  refused(
    call,
    `call id ${call.toolCallId} repeats an earlier call's in this reply, so this call didn't run: send it again`,
    ids,
  )

/** A task's context less what its def and phase fix. */
export type TaskRunArgs = Omit<TaskRunContext, 'db' | 'branchId' | 'task' | 'readFields'>

export type TaskRunOptions =
  | {
      /** What each step sends; the task's own tools when absent. It dispatches its own either way. */
      readonly offered?: readonly CloseTool[]
      /** Absent, the task runs in a conversation of its own. */
      readonly carrier?: undefined
    }
  | {
      /** One list for the whole conversation: a changed one would invalidate what follows it. */
      readonly offered: readonly CloseTool[]
      /** The part's conversation, under `single`. */
      readonly carrier: PartCarrier
    }

/**
 * chapter-close.md → Conversations: one task, on its part's conversation or its own, until a reply
 * calls no tool, the budget runs out or a step stops it. Every step carries the cache marker.
 */
export async function* runCloseTask(
  def: CloseTaskDef,
  args: TaskRunArgs,
  { offered, carrier = new PartCarrier() }: TaskRunOptions = {},
): AsyncGenerator<PhaseEmittedEvent, TaskEnd, GroupOutcome | undefined> {
  // The guard reads the branch with the phase's db, and the orchestrator applies groups there.
  const ctx: TaskRunContext = {
    ...args,
    db: args.phase.db,
    branchId: args.phase.branchId,
    task: def.task,
    readFields: def.readFields,
  }
  const { ledger, ...promptCtx } = ctx
  // Fresh read set each time: a row read in an earlier task or before a mid-task reset is unread.
  const begin = (from: TaskStart): { dispatch: DispatchContext; prompt: PromptHalves } => {
    const readSet = createReadSet()
    readSet.add(from.seeds)
    return {
      dispatch: { ...ctx, readSet },
      prompt: def.render(from, { ...promptCtx, writesSoFar: ledger.writesSoFar(ctx.ids) }),
    }
  }
  const start = await def.start(promptCtx)
  if (start === null) return { status: 'finished' }
  let { dispatch, prompt } = begin(start)
  const own = ownToolsOf(def.tools, ctx.loreCreateCap)
  const tools = toolStepTools(offered ?? own)
  const byName = new Map(own.map((tool) => [tool.name, tool]))
  const at = { actionId: ctx.phase.actionId }
  const logReset = (reset: ConversationReset): void =>
    logger.debug(
      'memory.close_conversation_reset',
      { task: def.task, part: ctx.part, ...reset },
      at,
    )
  const joined = carrier.join(prompt)
  if (joined.reset !== undefined) logReset(joined.reset)
  let { conversation, carried } = joined
  const stop = (reason: TaskStopReason): TaskEnd => {
    ledger.stop({ task: def.task, part: ctx.part, reason })
    carrier.clear({ trigger: 'prior-stop', stopReason: reason })
    return { status: 'stopped', reason }
  }
  // The close's failure names no task or part; this line does.
  const fail = (error: PipelineError): TaskEnd => {
    logger.debug(
      'memory.close_task_failed',
      { task: def.task, part: ctx.part, kind: error.kind },
      at,
    )
    return { status: 'failed', error }
  }

  let step = 1
  while (step <= CLOSE_TASK_STEP_BUDGET) {
    if (ctx.phase.abortSignal.aborted) return { status: 'aborted' }
    const result = await generateToolStep(
      TARGET,
      {
        prompt: { system: conversation.system, user: conversation.openingUser },
        messages: conversation.tail,
        tools,
        // On a carried conversation an overflow comes back as a stop, which resets below.
        firstCall: step === 1 && !carried,
      },
      ctx.config,
      ctx.phase.abortSignal,
      { actionId: ctx.phase.actionId, cacheSystemPrefix: true },
    )
    yield* retriedAttemptEvents(result, TARGET)
    if (result.status === 'not-configured')
      return fail({
        kind: 'config-resolver',
        failure: result.kind,
        target: TARGET,
        phaseName: CLOSE_PHASE.agent,
      })
    if (result.status === 'failed') return fail(toPipelineError(result.error, TARGET))
    if (result.status === 'aborted') return { status: 'aborted' }
    if (result.status === 'stopped') {
      if (!carried || !outgrewWindow(result)) return stop(result.reason)
      // Fresh from here on, so a task resets at most once; the attempt spends no step.
      carried = false
      if (step === 1) logReset({ trigger: 'task-start' })
      else {
        logReset({ trigger: 'mid-task', step })
        const fresh = await def.start(promptCtx)
        // Ahead of the null check: a cancelled task with nothing left would read as finished.
        if (ctx.phase.abortSignal.aborted) return { status: 'aborted' }
        if (fresh === null) return { status: 'finished' }
        ;({ dispatch, prompt } = begin(fresh))
      }
      conversation = openConversation(prompt)
      continue
    }

    ledger.noteReply()
    const { calls, invalidCalls, responseMessages } = result.step
    if (calls.length === 0 && invalidCalls.length === 0) {
      carrier.finish(conversation, stepMessages(responseMessages, [], new Set()))
      return { status: 'finished' }
    }
    // The SDK answers these itself: nothing else says why a slipping task spent its budget.
    for (const { toolName, detail } of invalidCalls)
      logger.debug(
        'memory.close_tool_call_invalid',
        { task: def.task, part: ctx.part, tool: toolName, detail },
        at,
      )
    ledger.noteToolCall()
    const answers: ToolAnswer[] = []
    const answered = new Set<string>()
    for (const call of calls) {
      if (ctx.phase.abortSignal.aborted) return { status: 'aborted' }
      const tool = byName.get(call.toolName)
      if (answered.has(call.toolCallId)) answers.push(repeatedId(call, ctx.ids))
      else if (tool === undefined) {
        logger.debug(
          'memory.close_tool_outside_task',
          { task: def.task, part: ctx.part, tool: call.toolName },
          at,
        )
        answers.push(outsideTask(call, own, ctx.ids))
      } else answers.push(yield* dispatchToolCall(call, tool, dispatch))
      answered.add(call.toolCallId)
    }
    // The SDK answers an invalid call once per id at most; the driver refuses the copies after it.
    const seenInvalid = new Set<string>()
    for (const call of invalidCalls) {
      if (answered.has(call.toolCallId) || seenInvalid.has(call.toolCallId))
        answers.push(repeatedId(call, ctx.ids))
      seenInvalid.add(call.toolCallId)
    }
    conversation = {
      ...conversation,
      tail: [...conversation.tail, ...stepMessages(responseMessages, answers, answered)],
    }
    step += 1
  }
  // An abort raised inside the last step's calls is a cancel, not a spent budget.
  if (ctx.phase.abortSignal.aborted) return { status: 'aborted' }
  return stop('budget')
}
