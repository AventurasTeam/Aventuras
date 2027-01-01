import type { ModelMessage } from 'ai'

import type { PromptHalves, ToolStepResult } from '@/lib/ai'
import type { ModelSettings } from '@/lib/db'

import { ownToolsOf } from './lore-tools'
import type { CloseAgentSlots } from './slots'
import type { CloseTool } from './tool'
import type { CloseLedger } from '../intermediates'

/** memory/chapter-close.md → Conversations: what the two switches come to for one close. */
export type CloseShape =
  | { readonly conversation: 'split'; readonly tools: 'separate' | 'shared' }
  | { readonly conversation: 'single'; readonly tools: 'shared' }

/** Unset reads split and separate; `single` always shares, whatever is stored. */
export function closeShapeOf({
  closeConversation = 'split',
  closeTools = 'separate',
}: Pick<ModelSettings, 'closeConversation' | 'closeTools'>): CloseShape {
  // A list that changed mid-conversation would invalidate everything after it.
  if (closeConversation === 'single') return { conversation: 'single', tools: 'shared' }
  return { conversation: closeConversation, tools: closeTools }
}

/** What every prose task is offered under `shared`. */
export function partToolUnion(slots: CloseAgentSlots, loreCreateCap: number): readonly CloseTool[] {
  const union = new Map<string, CloseTool>()
  for (const entry of slots.perPart) {
    if (entry.kind !== 'task') continue
    for (const tool of ownToolsOf(entry.def.tools, loreCreateCap)) {
      const held = union.get(tool.name)
      if (held !== undefined && held !== tool)
        throw new Error(`partToolUnion: two tools are named ${tool.name}`)
      union.set(tool.name, tool)
    }
  }
  return [...union.values()]
}

export type TaskStopReason = CloseLedger['stopped'][number]['reason']

/** A conversation as a step sends it: the pair, then what followed. */
export type PartConversation = {
  system: string
  openingUser: string
  tail: readonly ModelMessage[]
}

export type ClearCause =
  | { trigger: 'prior-stop'; stopReason: TaskStopReason }
  | { trigger: 'empty-finish' }

/** What `memory.close_conversation_reset` logs beside the task and part. */
export type ConversationReset =
  | ClearCause
  | { trigger: 'task-start' }
  | { trigger: 'mid-task'; step: number }
  | { trigger: 'system-diverged' }

/** What a task runs on: a carried conversation holds an earlier task's turns, and logs no reset. */
export type JoinedConversation =
  | { readonly conversation: PartConversation; readonly carried: true; readonly reset?: undefined }
  | {
      readonly conversation: PartConversation
      readonly carried: false
      /** To log before the task's first step. */
      readonly reset: ClearCause | { trigger: 'system-diverged' } | undefined
    }

export function openConversation({ system, user }: PromptHalves): PartConversation {
  return { system, openingUser: user, tail: [] }
}

// A server with no reasoning parser leaves it in the text, its opening tag at times in the prompt.
const REASONING_END = '</think>'

// Reasoning alone doesn't count: a template that strips earlier turns' reasoning would leave an
// empty assistant turn.
const hasAnswer = (text: string): boolean => text.split(REASONING_END).at(-1)?.trim() !== ''

function hasText(message: ModelMessage): boolean {
  if (message.role !== 'assistant') return false
  if (typeof message.content === 'string') return hasAnswer(message.content)
  return message.content.some((part) => part.type === 'text' && hasAnswer(part.text))
}

/**
 * memory/chapter-close.md → Conversations: what one part's prose tasks share under `single`. A
 * cause is held from the clear until a task starts fresh, which may be never.
 */
export class PartCarrier {
  private held: PartConversation | undefined
  private cause: ClearCause | undefined

  /**
   * The conversation a task runs on: the part's with its user half added, else its own. The part's
   * is taken out: only `finish` gives it back.
   */
  join(prompt: PromptHalves): JoinedConversation {
    const { held, cause } = this
    this.held = undefined
    this.cause = undefined
    if (held === undefined)
      return { conversation: openConversation(prompt), carried: false, reset: cause }
    if (held.system !== prompt.system)
      return {
        conversation: openConversation(prompt),
        carried: false,
        reset: { trigger: 'system-diverged' },
      }
    return {
      conversation: { ...held, tail: [...held.tail, { role: 'user', content: prompt.user }] },
      carried: true,
    }
  }

  /** Keeps a finished task's conversation for the next, its last reply included. */
  finish(conversation: PartConversation, reply: readonly ModelMessage[]): void {
    if (reply.some(hasText)) this.held = { ...conversation, tail: [...conversation.tail, ...reply] }
    else this.clear({ trigger: 'empty-finish' })
  }

  /** Drops the conversation; `cause` is what the next task to start fresh logs. */
  clear(cause: ClearCause): void {
    this.held = undefined
    this.cause = cause
  }
}

/** The prompt didn't fit, or the reply was cut where the window ends. */
export function outgrewWindow(stopped: Extract<ToolStepResult, { status: 'stopped' }>): boolean {
  return stopped.reason === 'window' || stopped.failure.cause === 'window'
}
