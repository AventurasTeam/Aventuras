/**
 * Image Analysis Schemas
 *
 * Zod schemas for scene analysis output from the LLM.
 * Used by ImageAnalysisService to identify imageable moments in narrative text.
 */

import * as z from 'zod'
import { createLogger } from '#lib/log.ts'

const log = createLogger('ImageAnalysis')

/**
 * Schema for a single imageable scene identified in narrative text.
 */
export const imageableSceneSchema = z.object({
  prompt: z
    .string()
    .describe(
      'Detailed image generation prompt (below 500 characters for standard, shorter for reference mode)',
    ),
  sourceText: z
    .string()
    .describe('Exact verbatim quote from narrative (3-15 words) for text matching'),
  sceneType: z
    .enum(['action', 'item', 'character', 'environment'])
    .describe('Type of visual moment'),
  priority: z.number().min(1).max(10).describe('Priority 1-10, higher = more important'),
  characters: z
    .array(z.string())
    .default([])
    .describe('Character names depicted (up to 3, first is primary)'),
  generatePortrait: z
    .boolean()
    .default(false)
    .describe('If true, generate a portrait for the first character'),
})

/**
 * Schema for the complete scene analysis result.
 */
export const sceneAnalysisResultSchema = z.object({
  scenes: z.array(imageableSceneSchema).describe('Array of identified imageable scenes'),
})

export const backgroundImageAnalysisResultSchema = z.object({
  changeNecessary: z.boolean().describe('Whether the background image needs to be changed'),
  prompt: z.string().describe('Prompt for generating background image'),
})

export type ImageableScene = z.infer<typeof imageableSceneSchema>
export type SceneAnalysisResult = z.infer<typeof sceneAnalysisResultSchema>
export type BackgroundImageAnalysisResult = z.infer<typeof backgroundImageAnalysisResultSchema>

/**
 * The valid scenes of a reply the schema rejected: a bare array of scenes or an object holding
 * `scenes`. Null when it is neither or none of its scenes are valid.
 */
export function recoverScenes(text: string): ImageableScene[] | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return null
  }

  const rawScenes = Array.isArray(parsed)
    ? parsed
    : Array.isArray((parsed as { scenes?: unknown })?.scenes)
      ? (parsed as { scenes: unknown[] }).scenes
      : null
  if (!rawScenes) return null

  const scenes: ImageableScene[] = []
  for (const raw of rawScenes) {
    const validated = imageableSceneSchema.safeParse(raw)
    if (validated.success) {
      scenes.push(validated.data)
    } else {
      log('Dropping malformed scene during recovery', validated.error.flatten())
    }
  }
  return scenes.length > 0 ? scenes : null
}
