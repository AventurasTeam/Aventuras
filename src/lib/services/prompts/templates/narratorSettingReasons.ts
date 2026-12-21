import { variableIsHonoured, type NarratorPrompts } from './templateReferences'

/** Raw story settings the narrator templates branch on; a pack decides what each value says. */
export const TARGET_RESPONSE_LENGTH_VAR = 'targetResponseLength'
export const NARRATOR_REINFORCEMENT_VAR = 'narratorReinforcement'
export const STYLE_PATTERNS_VAR = 'stylePatterns'
export const STYLE_ASSESSMENT_VAR = 'styleAssessment'

/** Why each narrator setting would have no effect, or `undefined` where it works. */
export interface NarratorSettingReasons {
  targetResponseLength?: string
  narratorReinforcement?: string
  /** Not a story setting: the Style Reviewer is global, so this only explains, never disables. */
  styleReview?: string
}

/**
 * `templateName` is the narrator template as the Vault shows it ("Adventure Mode"), so a reason can
 * say which template and which of its parts to change.
 */
export function narratorSettingReasons(
  prompts: NarratorPrompts,
  templateName: string,
): NarratorSettingReasons {
  const custom = !!prompts.customSystemPrompt
  // Where the variable was looked for: a custom system prompt replaces the System part.
  const neither = (variables: string) =>
    custom
      ? `Neither this story's custom system prompt nor the ${templateName} template's User part ` +
        `uses ${variables}`
      : `Neither part of the ${templateName} template in this story's prompt pack uses ${variables}`
  const styleBlock =
    `style guidance block (one that uses {{ ${STYLE_PATTERNS_VAR} }} or ` +
    `{{ ${STYLE_ASSESSMENT_VAR} }})`
  const reviewUsed =
    variableIsHonoured(STYLE_PATTERNS_VAR, prompts) ||
    variableIsHonoured(STYLE_ASSESSMENT_VAR, prompts)

  return {
    targetResponseLength: variableIsHonoured(TARGET_RESPONSE_LENGTH_VAR, prompts)
      ? undefined
      : `${neither(`{{ ${TARGET_RESPONSE_LENGTH_VAR} }}`)}, so this setting has no effect. ` +
        (custom
          ? 'Branch on it under # Format in the custom prompt.'
          : "Branch on it under # Format in the template's System part, or choose a pack that has it."),
    narratorReinforcement: variableIsHonoured(NARRATOR_REINFORCEMENT_VAR, prompts)
      ? undefined
      : `${neither(`{{ ${NARRATOR_REINFORCEMENT_VAR} }}`)}, so this setting has no effect. ` +
        (custom
          ? `Add it to the ${templateName} template's User part in the prompt pack.`
          : "Add it to the template's User part, or choose a pack that has it."),
    styleReview: reviewUsed
      ? undefined
      : custom
        ? `Neither this story's custom system prompt nor the ${templateName} template's User part ` +
          `has a ${styleBlock}, so the Style Reviewer does not run for this story. Add the block to ` +
          `the custom prompt.`
        : `The ${templateName} template in this story's prompt pack has no ${styleBlock}, ` +
          `so the Style Reviewer does not run for this story. Add the block to the template, or ` +
          `choose a pack that has it.`,
  }
}
