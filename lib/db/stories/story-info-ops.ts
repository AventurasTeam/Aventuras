import { z } from 'zod'

import { HEX_COLOR } from '@/lib/hex-color'

import type { SqlOp, Story } from '../types'

/**
 * The library-shaped `stories` columns Story Settings → About edits. `draft` is
 * not a reachable status here: the wizard owns that transition.
 */
export const storyInfoPatchSchema = z
  .object({
    title: z.string().trim().min(1),
    description: z.string().nullable(),
    tags: z.array(z.string().trim().min(1)),
    accentColor: z.string().regex(HEX_COLOR).nullable(),
    status: z.enum(['active', 'archived']),
    favorite: z.boolean(),
  })
  .partial()
  .strict()

export type StoryInfoPatch = z.infer<typeof storyInfoPatchSchema>

/** What the About tab renders and diffs against. */
export type StoryInfo = Pick<
  Story,
  'title' | 'description' | 'tags' | 'accentColor' | 'status' | 'favorite'
>

const COLUMN: Record<keyof StoryInfoPatch, string> = {
  title: 'title',
  description: 'description',
  tags: 'tags',
  accentColor: 'accent_color',
  status: 'status',
  favorite: 'favorite',
}

/** The patch as the row stores it; throws as `setStoryInfoOps` does. */
export function storyInfoColumns(patch: StoryInfoPatch): Partial<StoryInfo> {
  const { favorite, ...rest } = storyInfoPatchSchema.parse(patch)
  const columns: Partial<StoryInfo> = { ...rest }
  if (favorite !== undefined) columns.favorite = favorite ? 1 : 0
  return Object.fromEntries(Object.entries(columns).filter(([, value]) => value !== undefined))
}

/**
 * One key-scoped UPDATE, mirroring `setSettingsKeysOps`: only the keys passed
 * are written, so an unchanged column spread in can still lose a concurrent edit.
 *
 * @throws on an unknown key, an empty title, a `draft` status, or a non-hex accent.
 */
export function setStoryInfoOps(storyId: string, patch: StoryInfoPatch, nowMs: number): SqlOp[] {
  const entries = Object.entries(storyInfoColumns(patch)) as [keyof StoryInfo, unknown][]
  if (entries.length === 0) return []
  const assignments = entries.map(([key]) => `${COLUMN[key]} = ?`).join(', ')
  const values = entries.map(([key, value]) => (key === 'tags' ? JSON.stringify(value) : value))
  return [
    {
      sql: `UPDATE stories SET ${assignments}, updated_at = ? WHERE id = ?`,
      params: [...values, nowMs, storyId],
    },
  ]
}
