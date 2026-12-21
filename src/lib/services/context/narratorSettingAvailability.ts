import {
  narratorSettingReasons,
  PROMPT_TEMPLATES,
  type NarratorSettingReasons,
} from '#lib/services/prompts/templates/index.ts'
import { database } from '#lib/services/database.ts'
import { DEFAULT_PACK_ID } from '#lib/services/packs/index.ts'
import { ContextBuilder } from './context-builder'

export type { NarratorSettingReasons }

/** Resolves the narrator template a story on this pack and mode would send, and checks each setting. */
export async function resolveNarratorSettingAvailability(
  packId: string,
  mode: string | undefined,
  customSystemPrompt: string | undefined,
): Promise<NarratorSettingReasons> {
  const templateId = mode === 'creative-writing' ? 'creative-writing' : 'adventure'
  const templateName = PROMPT_TEMPLATES.find((t) => t.id === templateId)?.name ?? templateId
  const ctx = new ContextBuilder(packId)
  const [userTemplate, systemTemplate] = await Promise.all([
    ctx.resolveTemplate(`${templateId}-user`),
    customSystemPrompt ? undefined : ctx.resolveTemplate(templateId),
  ])
  return narratorSettingReasons(
    {
      userTemplate: userTemplate?.content,
      systemTemplate: systemTemplate?.content,
      customSystemPrompt,
    },
    templateName,
  )
}

/** The same check for an existing story, on the pack it is bound to. */
export async function resolveStoryNarratorSettingAvailability(
  storyId: string,
  mode: string | undefined,
  customSystemPrompt: string | undefined,
): Promise<NarratorSettingReasons> {
  const packId = (await database.getStoryPackId(storyId)) || DEFAULT_PACK_ID
  return resolveNarratorSettingAvailability(packId, mode, customSystemPrompt)
}
