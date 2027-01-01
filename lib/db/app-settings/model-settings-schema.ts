import { z } from 'zod'

// A leaf module: app-settings-schema imports the story schema, so the story's override can't
// import the profile's settings from there without a cycle.

/** The reasoning levels, ascending. Unset (no level) is the provider's default, not `none`. */
export const REASONING_LEVELS = [
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
] as const

export type ReasoningLevel = (typeof REASONING_LEVELS)[number]

/** The call settings a profile and a story's model override share (data-model.md → App settings storage). */
export const modelSettingsSchema = z.object({
  temperature: z.number().min(0).max(2).optional(),
  maxOutput: z.number().int().positive().optional(),
  /** Unset sends no reasoning field; `none` is sent, asking the model not to reason. */
  reasoning: z.enum(REASONING_LEVELS).optional(),
  /** Seconds per attempt; unset = no limit on narrative streams, 300 s on agent calls. */
  timeout: z.number().optional(),
  structuredOutput: z.enum(['auto', 'force-on', 'force-off']).optional(),
  /** Unset reads `split`, a conversation per task (chapter-close.md → Conversations). */
  closeConversation: z.enum(['split', 'single']).optional(),
  /** Unset reads `separate`; under a `single` conversation a close shares its tools regardless. */
  closeTools: z.enum(['separate', 'shared']).optional(),
  customJson: z.record(z.string(), z.unknown()).optional(),
})

export type ModelSettings = z.infer<typeof modelSettingsSchema>
