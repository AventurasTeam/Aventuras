import * as z from 'zod'
import type { PromptContext } from './module'
import type { Ruleset } from './registry'

const recipient = z
  .enum(['actor', 'target'])
  .describe('"actor" is the player character, "target" the character the action is aimed at')

/**
 * The adjudicator's output for this ruleset. Flat, with every module field optional, because
 * structured output handles that more reliably than a union per kind; each resolver and effect
 * re-parses its own part.
 */
export function adjudicationSchema(ruleset: Ruleset) {
  const shape = new Map<string, z.core.$ZodType>([
    [
      'needsCheck',
      z
        .boolean()
        .describe('True only when the outcome is uncertain and failure would be interesting'),
    ],
    ['reason', z.string().describe('One sentence on why this does or does not need a roll')],
  ])

  const [firstKind, ...otherKinds] = ruleset.kinds
  if (firstKind) shape.set('kind', z.enum([firstKind, ...otherKinds]).optional())
  shape.set(
    'target',
    z.string().optional().describe('Exact name of the character the action is aimed at, if any'),
  )
  for (const [name, schema] of ruleset.fields) shape.set(name, z.optional(schema))

  const [firstEffect, ...otherEffects] = ruleset.effectTypes
  if (firstEffect) {
    const effectShape = new Map<string, z.core.$ZodType>([
      ['type', z.enum([firstEffect, ...otherEffects])],
      ['on', z.enum(['success', 'failure']).describe('Which outcome this consequence follows')],
      ['to', recipient],
    ])
    for (const [name, schema] of ruleset.effectFields) effectShape.set(name, z.optional(schema))
    shape.set(
      'effects',
      z
        .array(z.object(Object.fromEntries(effectShape)))
        .optional()
        .describe('Mechanical consequences of success or failure'),
    )
  }

  return z.object(Object.fromEntries(shape))
}

export type Adjudication = z.infer<ReturnType<typeof adjudicationSchema>>

/** Each enabled module's guidance for the adjudicator, in module order. */
export function adjudicationGuidance(ruleset: Ruleset, ctx: PromptContext): string {
  return ruleset.modules
    .map((module) => module.adjudication?.prompt?.(ctx) ?? null)
    .filter((text): text is string => !!text)
    .join('\n\n')
}
