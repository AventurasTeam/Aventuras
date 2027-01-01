import type { ModelSettings } from '@/lib/db'

import { ownToolsOf } from './lore-tools'
import type { CloseAgentSlots } from './slots'
import type { CloseTool } from './tool'

/** memory/chapter-close.md → Conversations: what the two switches come to for one close. */
export type CloseShape = { conversation: 'split' | 'single'; tools: 'separate' | 'shared' }

/** Unset reads split and separate; `single` always shares, whatever is stored. */
export function closeShapeOf({
  closeConversation = 'split',
  closeTools = 'separate',
}: Pick<ModelSettings, 'closeConversation' | 'closeTools'>): CloseShape {
  return {
    conversation: closeConversation,
    // A list that changed mid-conversation would invalidate everything after it.
    tools: closeConversation === 'single' ? 'shared' : closeTools,
  }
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
